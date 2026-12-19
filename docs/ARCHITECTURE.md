# Architecture

This document describes how `dsh-local-models` is put together inside DeepSeek Harness (DSH) 0.3.0-rc.3: the Host and browser modules, the management API, the data directory, the download and verification pipeline, the `llama-server` runtime lifecycle, and the LLM adapter. For build/test instructions see [DEVELOPMENT.md](DEVELOPMENT.md); for user-facing behaviour see [README.md](../README.md) and [README.zh.md](../README.zh.md).

## 1. At a glance

The plugin is one DSH bundle with two halves plus a thin shared contract layer:

```text
┌──────────────────────────── DSH Web / Desktop window ───────────────────────────┐
│  browser half (lib/client.js)                                                   │
│  src/client/index.tsx → settings.section slot (id "local-models", order 15)     │
│  LocalModelsPage / CatalogView / InstalledView / AddView                        │
│  same-origin fetch → /dsh-local-models/api/*                                    │
└─────────────────────────────────────┬───────────────────────────────────────────┘
                                      │  DSH webServer (auth: required, prefix route)
┌─────────────────────────────────────▼───────────────────────────────────────────┐
│  DSH Host process — Host half (lib/host/index.js)                                │
│  index.ts composes:                                                             │
│    ModelStore · CatalogService · DownloadManager · RuntimeInstaller             │
│    LocalModelsRuntime (router manager) · LocalModelsAdapter (DSH llm registry)  │
│    compaction sync (optional configEditor)                                      │
└─────────┬───────────────────┬──────────────────────────┬───────────────────────┘
          │ loopback HTTP     │ child process tree       │ files
          ▼                   ▼                          ▼
   llama-server router   model children             <dataDir>/
   (127.0.0.1:<port>,    (one per loaded model)     models.json, models/, downloads/,
    random API key)                                  partial/, runtime/, logs/, qwen4-8gb-strata/
          ▲
          │ POST /v1/chat/completions (SSE)
   LocalModelsAdapter ── DSH llm registry ── native model selector, /model, agent loop
```

- The **browser half** only renders the settings page and calls the plugin's same-origin JSON API. It has no Node access and does not start processes.
- The **Host half** owns all state: the model registry, download queue, runtime process, and the LLM adapter registration. It registers the API on DSH's existing authenticated web server; it opens no listener of its own.
- The only listening sockets are DSH's web server and the `llama-server` router on `127.0.0.1`, using a port picked at random and an API key generated per router start.
- Installed models are exposed as a normal DSH LLM provider (`local-models`), so the native model selector, `/model` popup, and agent loop work without plugin-specific UI code.
- `src/host/bundles.ts` holds the static **attached asset-bundle** presets. They reuse the download queue and appear in the same task list, but their files stay under a bundle directory and never enter `ModelStore` or the LLM provider.

`src/shared/contracts.ts` is the dependency-free wire/persistence vocabulary shared by both halves (`InstalledModel`, `DownloadTask`, `LocalModelsState`, request bodies, the `ApiOk`/`ApiErrorBody` envelope, …). `src/shared/constants.ts` holds the package, provider, route prefix and names.

## 2. Host modules

| Module | Responsibility |
| --- | --- |
| `src/host/index.ts` | Plugin entry: exports `name`, `inject = ['llm']`, `Config`, `apply`. Resolves config, loads the store, creates services, registers the LLM adapter and the API, wires the optional `webServer`, optional `configEditor`, model-change notifications and disposal. Passes a non-empty `config.hfEndpoint` to `CatalogService`. |
| `src/host/config.ts` | Schemastery `ConfigSchema`, defaults (`DEFAULT_RUNTIME`), and `resolveConfig()` (resolves `dataDir`, clamps values, derives `resolvedDataDir`/`dshHome`). `hfEndpoint` resolves plugin config → `HF_ENDPOINT` → `''` (default in `CatalogService` is `https://huggingface.co`), so an explicit config value wins. |
| `src/host/store.ts` | `ModelStore`: durable registry in `models.json`; atomic JSON writes; id/slug generation; `prepare`, `add`, `update`, `remove`; guarded deletion of managed model directories only. Also exports `readJson`, `writeJsonAtomic`, `ensureDir`. |
| `src/host/api.ts` | Builds the management API handler: request validation, response envelopes, model actions (start/stop/delete/setMode), runtime detect/install, state assembly (`modelView`). |
| `src/host/http.ts` | JSON helpers: bounded body reader (64 KiB default), `sendJson`, `sendError`, `HttpError`, field validators, error-code extraction. |
| `src/host/catalog.ts` | `CatalogService`: search/detail for `curated`, `huggingface` and `modelscope`; quantization grouping; `downloadPlan()` (pinned revision + files + source list); per-file URL/auth resolution; in-memory 5-minute cache. Accepts `hfEndpoint` (from config or `HF_ENDPOINT`, else `https://huggingface.co`) and builds all Hugging Face live URLs and its first-party auth origin from it. |
| `src/host/catalog/hf.ts` | Hugging Face URL builders and response mappers (search, model detail, tree pagination, resolve/raw URLs). Search/detail mapping sets `sizeBytes = gguf.totalFileSize` and `sizeScope: 'repo'`; `gguf.total` is a parameter count and is never used as a byte size. |
| `src/host/catalog/ms.ts` | ModelScope URL builders and response mappers (search, legacy repo files, commit lookup, file URLs). Search/detail mapping sets `sizeBytes = file_size` and `sizeScope: 'repo'`. |
| `src/host/catalog/curated.ts` | Accessors over the generated curated table; offline search; `orderedCuratedSources()` applies the preferred-source order. Curated entries set `sizeBytes = recommended.sizeBytes` with `sizeScope: 'model'`. |
| `src/host/catalog/quant.ts` | Pure GGUF path/quant parsing: quant tokens, shard grouping, auxiliary-file detection, **projector (`mmproj`) pairing** (`chooseProjectorForVariant`, preference `Q8_0 → F16 → BF16 → others` after an exact-quant match), variant `role`/`inputModalities`, recommendation order, parameter guessing, display names. |
| `src/host/catalog/provenance.ts` | Pure source classification (`classifyProvenance`): `publisher` (repo owner), `modelVendor` (original brand from a known rule or curated vendor hint) and `publisherKind` (`official` only for a vendor's own handle, else `community`). Exports `VENDOR_RULES`, `publisherFromRepoId`, `resolveVendorHint` and helpers; no network or filesystem I/O. |
| `src/host/catalog/paths.ts` | Repository-id, SHA-256, commit and safe relative-path validation. |
| `src/host/catalog/http.ts` | Catalog HTTP client: timeouts, one retry, redirect handling, same-origin Authorization, endpoint rewriting, next-link parsing. |
| `src/host/catalog/errors.ts`, `types.ts` | `CatalogError` codes, labels, and internal plan/source types. |
| `src/host/curated-data.ts` | **Generated** pinned curated table (10 entries: eight text + two vision, each with both sources, files, sizes, SHA-256, license and any paired `mmproj`). Written by `scripts/build-curated.mjs`; do not edit by hand. |
| `src/host/bundles.ts` | Preset attached asset bundles: `BundleFilePlan`, `BundlePreset`, `BUNDLE_PRESETS` and the current `STRATA_QWEN4_BUNDLE` (id `qwen4-strata-8gb`, fixed task id `bundle-qwen4-strata-8gb`, non-installed modelId `qwen4-35b-a3b-strata-8gb`, name `Qwen4-35B-A3B · Strata 8GB 套件`, targetDir `qwen4-8gb-strata`, source label `Hugging Face`, quant `UD-IQ4_XS`, vendor `Strata 8GB`, and six pinned files with relative path, URL, size and SHA-256). Pure data; no install or runtime code. |
| `src/host/downloads.ts` | `DownloadManager`: persisted task queue and two independent lanes (one model worker + one bundle worker), repo/url/bundle plans (a repo plan may carry a `role: 'mmproj'` file), HTTP Range resume, redirects with per-hop auth, per-file size/SHA-256 (+ GGUF magic for model files), one-time bundle auto-adoption and adoption marker, bundle-plan validation, in-place bundle verification without installation, atomic install into `models/<id>/`, pause/resume/cancel/retry/dismiss, restart recovery. |
| `src/host/runtime-contract.ts` | `RuntimeManager` / `RuntimeAccess` interfaces and `Logger`; keeps the adapter and orchestration independent of the runtime implementation. |
| `src/host/runtime.ts` | `LocalModelsRuntime`: runtime detection/probing, router launch, `models.ini` generation, health polling, state mapping, `startModel`/`stopModel`/`ensureModelLoaded`/`reloadModels`/`dispose`, log redaction, load diagnostics, hardware sampling. |
| `src/host/runtime-manifest.ts` | Pinned llama.cpp b13146 manifest: six assets (OS/arch/backend/archive/exec path), URL, size, SHA-256, asset id, host allow-lists, asset selection and static validation. |
| `src/host/runtime-installer.ts` | `RuntimeInstaller`: status/progress phases, de-duplicated install, cancellation, allow-listed redirects, size+SHA-256 verification, safe zip/tar.gz extraction (fflate), staging + atomic swap, marker file, reuse of a valid install, CPU fallback. |
| `src/host/hardware.ts` | Best-effort CPU/RAM/GPU probe (`nvidia-smi`, Windows CIM fallback, 60 s GPU cache); never rejects. |
| `src/host/gguf.ts` | Read-only GGUF header probe: architecture, native context length, display name; all failures degrade to `{}`. |
| `src/host/import.ts` | `importLocalGguf()`: optional `mmprojPath`; absolute-path, `.gguf`, role/naming (main must not be a projector; projector must contain `mmproj`/`projector`), GGUF magic, size, conflicting-model/projector detection, native-context clamping, store registration of both files without copying. |
| `src/host/compaction.ts` | Policy builder/merger and `syncCompactionPolicies()` for `compaction-basic`; only edits a top-level, live (addressable) row (see §8). |
| `src/host/adapter.ts` | `LocalModelsAdapter extends LlmAdapter`: `providerInfo`, `listModels`, `resolveModel`, `stream`; per-model `inputModalities`; optional `resolveAttachments` callback wired to DSH's `attachments` service; OpenAI-compatible SSE parsing/translation, usage mapping, failure classification, terminal `finish` guarantee. |
| `src/host/history.ts` | DSH → OpenAI chat-body translation for the two modes; system-reminder stripping; tool schema/call mapping; `supportsImageInput`/`modelInputModalities`; `IMAGE_REQUEST_LIMITS`; `prepareImageUrls()` → `readImageRequest` → `image_url` data URLs; placeholder degradation for text-only/no-image paths. |
| `src/host/sse.ts` | Server-sent-events parsing for the llama-server response. |
| `src/host/process-tree.ts` | Platform-aware process-tree spawn options and termination (Windows `taskkill /T /F`, POSIX process groups) plus exit waiting. |

## 3. Browser modules

The client is bundled by `tsdown` into `lib/client.js` in DSH's `window.__ModuleLoader__.load({ id: "dsh-local-models", … })` format. React and `react/jsx-runtime` stay external (supplied by DSH's module table); all other helpers are inlined. No DSH client primitives are imported as modules.

| Module | Responsibility |
| --- | --- |
| `src/client/index.tsx` | Entry: `inject = ['slots', 'locale']`; registers the `local-models` dictionary namespace, the `settings.section` entry (`id: 'local-models'`, `order: 15`, label from locale, `locale: NS`) and the matching `settings.section.icon` entry. |
| `src/client/LocalModelsPage.tsx` | Page shell: header (title, hardware, engine chip), engine install/detect banner, tab switcher, global feedback, state polling (~1.2 s, pauses when hidden/unmounted, AbortController), and the three views. Passes the current `state.hardware` down to `CatalogView` / `AddView` for the minimum-memory hint. |
| `src/client/CatalogView.tsx` | Search with debounce/cancellation, source switch (Curated / Hugging Face / ModelScope) and a source hint, a **compact publisher dropdown** backed by the legacy `vendor` search field (only publishers from the current source's results; a fresh unfiltered search replaces the list, switching source clears the filter and its choices), result cards with provenance badges (publisher, Official/Third-party, Vendor when different) and a **Vision** badge, a provenance legend, model detail with quantization list (incl. a "Includes vision projector" hint and per-row fit chips), license/gated hints, "load more". `ResultCard` and `DetailHeader` suppress fit estimates for repository aggregates and Engram/offload models, relabel aggregate sizes **仓库合计 / Repo total**, and pass `offloadHint={isOffloadMoEModel(...)}` to `QuantList`. |
| `src/client/InstalledView.tsx` | Download task cards (progress, speed, ETA, pause/resume/cancel/retry/dismiss) and installed-model cards (status, context, **Vision** badge, provenance badges derived from `modelView`, mode switch, start/stop/delete with inline confirmation, errors). Read-only: no local paths are shown. |
| `src/client/AddView.tsx` | Three add paths: local `.gguf` import (with an optional **Vision projector (mmproj) path** field), direct URL download (optional SHA-256; single file only), repository ID → file/quant picker. Receives `hardware` for the detail header/quant list fit hints and passes `offloadHint` for Engram/offload models. |
| `src/client/api.ts` | Typed same-origin JSON client; unwraps `ApiOk<T>` and turns `ApiErrorBody`/network failures into readable errors. |
| `src/client/pure.ts` | Pure helpers used by the views and tests: byte/speed formatting, filtering, source/tab ids, basename, vision helpers (`supportsImage`, `isVisionInstalled`, `isVisionCatalog`, variant projector checks), and the minimum-memory estimate (`estimateMinMemoryBytes`, `machineMemoryTarget`, `machineMemoryFit`; 15% / 768 MiB floor) plus the scope/exception helpers `isRepoAggregateSize` and `isOffloadMoEModel`. |
| `src/client/locales.ts` | `zh` and `en` dictionaries for the whole page (namespace `local-models`); the client test checks `en` covers every `zh` key. |
| `src/client/ui.tsx`, `styles.ts` | Small local UI primitives/icons and the page's scoped CSS (`lm-` class prefix, DSH design tokens only, light/dark-aware). |

The page registers only a settings section; it does not contribute to the composer or model selector. Those surfaces pick up the new provider because the Host registers an `LlmAdapter` with DSH's `llm` service and emits `llm/models-updated` when the installed set changes.

### Size scope and minimum-memory fit hints (client-side only)

`CatalogModel.sizeScope?: 'model' | 'repo'` (in `src/shared/contracts.ts`) says what `sizeBytes` measures. `'model'` is one loadable model variant (for curated entries, the recommended quantization); `'repo'` is the whole-repository total reported by online search/detail across all quantizations and files. Omitted means `'model'` for curated/older payloads; the client defensively treats a missing scope on `huggingface`/`modelscope` as aggregate.

- **Mapping**: `curatedModel` sets `sizeBytes = recommended.sizeBytes` and `sizeScope: 'model'`. `mapHfSearchItem` and `hfModelFromDetail` (detail reuses the search mapping) set `sizeBytes = raw.gguf.totalFileSize` and `sizeScope: 'repo'`; `raw.gguf.total` is a parameter count and is never converted to bytes, so a repository with only `gguf.total` shows no size. `mapMsSearchItem` and `msModelFromDetail` set `sizeBytes = raw.file_size` and `sizeScope: 'repo'`.
- `isRepoAggregateSize(model)` returns `true` for `sizeScope: 'repo'`, `false` for `'model'`, and for a missing scope returns `true` only for online sources (`huggingface`/`modelscope`), `false` for curated/unknown. `isOffloadMoEModel({name, repoId, family?})` lowercases those three strings and matches `/qwen4/` plus `/(a3b|35b|engram)/` (for example `Qwen4-35B-A3B`, `huihui-ai/Qwen4-35B-A3B-abliterated`).
- `estimateMinMemoryBytes(sizeBytes)` = `ceil(sizeBytes + max(sizeBytes × 0.15, 768 MiB))`; `undefined` for unknown or non-positive sizes. For a vision variant the input is `variant.sizeBytes`, which already includes its paired `mmproj`.
- `machineMemoryTarget(hardware)` prefers `hardware.vramBytes` when it is finite and `> 0` (`target: 'vram'`); otherwise it uses `hardware.totalMemoryBytes` (`target: 'ram'`); otherwise no hint. A missing or zero VRAM value is never reported as VRAM. `machineMemoryFit(sizeBytes, hardware)` returns `{target, availableBytes, needBytes, tooLarge}` where `tooLarge` is the strict `needBytes > availableBytes`.

`LocalModelsPage` passes `state.hardware` into `CatalogView` and `AddView`, which forward it to `ResultCard`, `DetailHeader` and `QuantList`. Only model-scope sizes feed a fit:

- **ResultCard**: `aggregateSize || offloadModel ? undefined : machineMemoryFit(item.sizeBytes, hardware)`. Curated cards (`sizeScope: 'model'`) show a warning chip only when `tooLarge`; online cards are aggregate, show no fit chip, and label the size chip **Repo total / 仓库合计** (`catalog.detail.repoSizeShort`) with the `catalog.detail.repoSize` tooltip. The fit chip (`Min VRAM ~X` / `Min RAM ~X`) is a warning only when `tooLarge`.
- **DetailHeader**: the same suppression (`aggregateSize || offloadModel ? undefined : ...`). Online detail shows the aggregate chip with the repo-total label/tooltip and no fit chip/note; curated detail still uses its model-scope recommended size, shows the chip when computable and adds the warning sentence when oversized. For an offload model it also shows the `catalog.fit.offloadHint` note.
- **QuantList**: always computes `machineMemoryFit(variant.sizeBytes, hardware)` from that row's own variant size, so per-quantization rows remain the authoritative per-variant numbers for online models. It receives `offloadHint` from `CatalogView` and `AddView` (default `false`). For a normal row the chip is `Min VRAM ~X` / `Min RAM ~X`, warning-styled only when `tooLarge`. With `offloadHint`, the chip is informational **Full load ~X VRAM/RAM** (`catalog.fit.fullLoadVram` / `catalog.fit.fullLoadRam`), never warning-styled and without an alert icon; its tooltip is `catalog.fit.offloadHint`. The formula is unchanged; only the wording changes from minimum to full load.
- **AddView**'s repository detail reuses the same `DetailHeader`/quantization list and passes `offloadHint` too.

Repository totals never enter `estimateMinMemoryBytes`/`machineMemoryFit`; the plugin does not enable the tiered expert/embedding offload that the Qwen4 note mentions. The hint is advisory: it never disables a button and does not affect downloads, starting or the network/runtime layers. Hardware facts come from the same probe shown in the page header (VRAM from `nvidia-smi`/CIM when available, else total RAM).

## 4. Management API

`index.ts` registers one **prefix** route on DSH's `webServer`:

- Path: `/dsh-local-models/api`
- `auth: 'required'` — DSH authenticates and applies its same-origin request checks before the handler runs.
- Every response is JSON; success is `{ ok: true, data: … }`, failure is `{ ok: false, error: { code, message } }`. Responses carry `cache-control: no-store` and `x-content-type-options: nosniff`.
- POST bodies are JSON objects, bounded to 64 KiB. Unknown fields and invalid types are rejected with `400 INVALID_REQUEST`; domain errors map to 404/409/400/500 in `api.ts`.

| Method & path | Request | `data` on success | Purpose |
| --- | --- | --- | --- |
| `GET /state` | — | `LocalModelsState` | Runtime info, hardware sample, model views (with `runtimeStatus`), all download tasks, version, provider, data dir. Also refreshes router health and merges installer progress (`installSupported`, `installInProgress`, `installProgress`, `installError`). |
| `POST /search` | `{ source: 'curated' \| 'huggingface' \| 'modelscope', query?, vendor?, page?, limit? }` | `SearchResult` | Catalog search (`limit` 1–50, default 20; curated is offline). `vendor` is a legacy wire name for the **publisher filter**: it matches the repository owner for every source, while `query` still matches brand/model names. The UI only offers publishers from the current results. |
| `POST /detail` | `{ source, repoId, revision? }` | `RepoDetail` (model, revision, variants, page URL, note) | Quantization list and metadata for one repository. |
| `POST /downloads` | `DownloadRequest` (`kind: 'repo'` with `source/repoId/quant/revision?`, or `kind: 'url'` with `url/name?/sha256?`) | `{ task }` | Enqueue a model download. The Host resolves the plan/paths/checksums (a vision variant includes its paired `mmproj` as an extra plan file); the browser never supplies file paths. Direct URL plans are single-file. Bundle tasks are not created here; they come from preset adoption. |
| `POST /downloads/action` | `{ id, action: 'pause' \| 'resume' \| 'cancel' \| 'retry' \| 'dismiss' }` | `ActionResult` (`message?`, `task?`) | Control one download task, including an auto-adopted bundle task. |
| `POST /models/action` | `{ id, action: 'start' \| 'stop' \| 'delete' \| 'setMode', mode?: 'light' \| 'standard' }` | `ActionResult` (`message?`, `model?`) | Start (load), stop (unload), delete, or change conversation mode. Delete stops a loaded model, removes the registry entry, deletes only managed files under `models/<id>/`, reloads the runtime preset and notifies the model catalog. |
| `POST /import` | `{ path, mmprojPath?, name?, contextWindow?, maxTokens?, mode? }` | `{ model }` | Register a local `.gguf` by absolute path without copying; an optional absolute `mmprojPath` pairs a vision projector and yields `inputModalities: ['text', 'image']`. |
| `POST /runtime` | `{ action: 'detect' \| 'install' }` | `{ runtime }` | Re-run detection, or install the pinned runtime and detect it (501 if the installer is unavailable for the platform). |

Model changes emit `llm/models-updated` with the provider id (wrapped in try/catch) and schedule a best-effort compaction-policy sync (see §8). `GET /state` also calls the optional `onStateRead()` hook after building the state, which is the safe context for the compaction attempt. The client polls `GET /state` and uses the same actions; there is no custom Remote namespace or WebSocket.

Attached bundle tasks are auto-adopted by `DownloadManager.init()` (see §6) and then appear in `GET /state` downloads like any other task. The browser cannot submit a bundle plan: `/downloads` accepts only `repo` and `url`, and `action` treats bundle tasks by id. There is no separate bundle endpoint or UI.

## 5. Data directory

`config.dataDir` (default `$DSH_HOME/local-models`, where `DSH_HOME` defaults to `~/.dsh`) is resolved absolute and holds everything durable. It is deliberately outside the plugin package.

```text
<dataDir>/
├─ models.json                  # { version: 1, models: InstalledModel[] }
├─ models/<modelId>/<relative>  # managed downloads, one directory per installed model
├─ downloads/downloads.json     # { tasks: [{ task, plan, dedupeKey? }] } (persisted queue)
├─ downloads/bundles.json       # one-time bundle adoption marker { version: 1, adopted: [...] }
├─ partial/<taskId>/<index>.part# resumable bytes for one model-task file
├─ qwen4-8gb-strata/            # adopted attached bundle (download-only; never a model)
│  ├─ engine/…                  # Strata Windows CUDA 13 engine archive + installer (not extracted)
│  └─ models/…                  # UD-IQ4_XS shards, MTP Q8_0 head, mmproj-F16
├─ runtime/
│  ├─ llama-b13146/             # installed runtime (llama-server + DLLs + .dsh-runtime.json)
│  └─ models.ini                # generated llama-server preset; removed on dispose
└─ logs/
   ├─ plugin.log                # boot/lifecycle breadcrumbs written by index.ts
   └─ runtime.log               # llama-server router stdout/stderr; rotated at ~4 MiB
```

`ModelStore` owns `models.json`, the directory skeleton and managed-file deletion; `DownloadManager` owns `downloads/downloads.json`, `downloads/bundles.json`, `partial/` and the validated bundle target directories; `RuntimeInstaller` owns `runtime/llama-<tag>/`; `LocalModelsRuntime` owns `runtime/models.ini` and writes `logs/runtime.log`.

### Persisted records

`InstalledModel` (in `models.json`) stores: `id`, `name`, `description?`, `source` (`curated | huggingface | modelscope | url | local`), `repoId?`, `revision?`, `quant?`, `vendor?`, `family?`, `params?`, **`inputModalities?`** (`['text']` or `['text','image']`; omitted in older records means text-only), `license?`, `licenseUrl?`, `pageUrl?`, `files[]` (`role: 'model' | 'mmproj'`, absolute `path`, `relativePath?`, `sizeBytes`, `sha256?`), `primaryFile` (the main model — never the projector), `contextWindow`, `maxTokens`, `mode`, `sizeBytes` (sum of all files), `managed`, `verified`, `installedAt`. Paths are Host-side facts and never sent to a model. **Provenance (`publisher`, `modelVendor`, `publisherKind`) is not persisted**: `modelView()` derives it at read time from `source`/`repoId` (curated entries pass their vendor as the hint to `classifyProvenance`), so installed cards show the same labels; local imports and URL downloads have no repository provenance and get none. Older records pick the derived labels up on read/refresh.

`DownloadTask` (in `downloads.json` and `/state`) stores task identity and metadata plus `status` (`queued | downloading | verifying | paused | error | completed`), byte counters, speed/ETA estimates, per-file counters and `phase`/`error` text. The persisted entry also carries the resolved plan — `repo` source refs/files/SHA-256/metadata, a `url` spec, or a `bundle` plan (`bundleId`, `targetDir`, `files` with relative path, URL, size and SHA-256) — which lets a restart resume using the same pinned plan. On startup, tasks that were `downloading`/`verifying` are parked as `paused`; queued tasks remain queued and are pumped again. Two independent lanes drain the queue: model tasks (`repo`/`url`) run one at a time, and bundle tasks run one at a time, so one model and one bundle may transfer concurrently (at most 2). `waitForIdle()` covers both lanes and their queued work.

Bundle tasks are not submitted through the API. At init, `DownloadManager` checks each preset: if `<dataDir>/<targetDir>` exists and the preset id is not yet in `downloads/bundles.json` (`{ version: 1, adopted: [...] }`), it registers a queued task with the preset's fixed task id and persists a `bundle` plan; the marker prevents re-adoption after cancel or dismiss. A fresh data dir with no such folder gets no bundle task. Bundle files are not recorded in `models.json`; cancel removes only unfinished bundle files, dismiss keeps all files, and the plugin never extracts the engine archive or runs the installer.

`models/<modelId>/` directories are the only files the plugin will delete for a model. `removeManagedFiles()` resolves the directory against `modelsDir` and refuses anything outside it. Local imports (`managed: false`) only lose their registry entry.

## 6. Catalog and download pipeline

### Catalog

`CatalogService` uses public APIs without requiring a token. Its Hugging Face origin is the `hfEndpoint` option (from plugin config → `HF_ENDPOINT` → `https://huggingface.co`), used for HF search, detail, tree, page and download URLs; it also scopes the HF auth header. Optional `HF_TOKEN` / `MODELSCOPE_API_TOKEN` are read at construction and used through `authForEndpoint`: headers are only produced for the configured origin, and downloads re-evaluate them per hop so a redirect to a CDN never receives them. Search/detail results are cached in memory for five minutes (bounded to 200 entries). HF and ModelScope failures are normalized to `CatalogError` codes (`not_found`, `gated`, `rate_limited`, `upstream_error`, `upstream_unavailable`, …) with readable messages.

- **Hugging Face**: search with GGUF evidence and the text/vision pipeline allowlist (`text-generation`, `image-text-to-text`, `visual-question-answering`), detail + paginated tree at a commit, per-file SHA-256 from the tree/LFS metadata when available; models from vision tasks advertise `inputModalities: ['text','image']`; gated repos are flagged and never downloaded.
- **ModelScope**: search API, legacy repo-file listing, commit lookup; file URLs built from the endpoint + repo + revision. Text and vision tasks are accepted and mapped to the same `inputModalities` field.
- **Curated**: searches the generated table without network. `downloadPlan('curated')` uses the variant's pinned files (size + SHA-256) and a source list containing both hubs in preference order (`DSH_LOCAL_MODELS_PREFER_SOURCE=modelscope` flips it). `DownloadManager` tries the next source when one fails.
- **Quantization grouping** (`catalog/quant.ts`): parse the quant token from the file name/directory, group shards (`-00001-of-0000N`), skip auxiliary files (`mtp`, `dflash`, etc.), sort by the `PREFERRED_QUANTS` preference, then size; the first variant is marked `recommended`. Vision projectors (`mmproj`/`projector`) are not variants: `chooseProjectorForVariant()` picks **one** projector per variant — same quant as the main model first, otherwise `Q8_0 → F16 → BF16 → other known quants`, then name match, shallower path, path order. The chosen file is appended to `variant.files` with **`role: 'mmproj'`**, named in the variant note, and included in `variant.sizeBytes`. `modelscope`/`huggingface` details and the curated table expose `CatalogModel.inputModalities` (`['text','image']` only when a variant has a projector). File paths are validated as safe relative paths before use.
- **Size scope** (`CatalogModel.sizeScope`): curated entries (`curatedModel`) set `sizeBytes = recommended.sizeBytes` with `sizeScope: 'model'`. HF search (`mapHfSearchItem`) and detail (`hfModelFromDetail`, which reuses the mapping) set `sizeBytes = raw.gguf.totalFileSize` with `sizeScope: 'repo'`; `raw.gguf.total` is a parameter count and is never treated as bytes (no size is shown when only it is present). ModelScope search/detail (`mapMsSearchItem` / `msModelFromDetail`) set `sizeBytes = raw.file_size` with `sizeScope: 'repo'`. Online `sizeBytes` is therefore a repository aggregate across all quantizations/files, not the size of one loadable variant; see “Size scope and minimum-memory fit hints” in §3 for the client side.
- **Live sources pin a commit**: `downloadPlan()` for HF/ModelScope requires a commit SHA from detail; the plan carries it and the download uses `resolve/<commit>/<file>` (HF) or the revision file URL (ModelScope). The browser submits only source/repo/quant/revision.

### Provenance classification

`src/host/catalog/provenance.ts` is pure data + functions (no network, no filesystem):

- `publisherFromRepoId(repoId)` returns the owner segment of `owner/name` (preserving case) — the **publisher** / upload account.
- `classifyProvenance({ repoId, name?, vendorHint?, tags? })` returns `{ publisher?, modelVendor?, publisherKind }`:
  - **Curated (with `vendorHint`)**: `resolveVendorHint()` resolves the seed's vendor label through canonical names/aliases; `modelVendor` is the canonical brand (or the supplied label for an unknown brand); `official` only when the repo owner is one of that brand's `officialHandles`; otherwise `community`.
  - **Online (no hint)**: an official publisher handle first identifies its own vendor as `official` (for example `HuggingFaceTB` → Hugging Face); otherwise name + repoId + tags are matched against the `VENDOR_RULES` patterns (order matters: DeepSeek precedes Qwen so `DeepSeek-R1-Distill-Qwen-7B` resolves to DeepSeek) and the result is `community`; no match leaves `modelVendor` undefined — the plugin never fabricates an original vendor.
- Registry (`VENDOR_RULES`): Qwen (`qwen`, `qwenlm`), DeepSeek (`deepseek-ai`, `deepseek`), Meta (`meta-llama`), Google (`google`, `google-deepmind`), Mistral (`mistralai`), Microsoft (`microsoft`), OpenAI (`openai`), Hugging Face (`huggingfacetb`, `huggingface`), OpenGVLab, OpenBMB, NVIDIA, IBM, Moonshot AI, Zhipu and AllenAI. Pattern guards keep names like `ollama` / `TinyLlama` from resolving to Meta. The table is an in-plugin hint, not a platform certification or a quality signal.
- HF (`hf.ts`) and ModelScope (`ms.ts`) search/detail mappers attach these fields to `CatalogModel`; curated (`curated.ts`) does the same using the entry's `vendor` as the hint. The legacy `vendor` field is still populated for wire compatibility (curated historically carried the brand there; online results carried the uploader/author), and the `/search` request field keeps the name `vendor` while matching the repository owner for every source (publisher filter). `query` continues to match brand/model names (including `modelVendor`).
- On the server, installed-model provenance is derived in `modelView()` (api.ts) from `source`/`repoId` (curated passes the vendor hint); it is not stored in `models.json`. Local imports and direct-URL downloads have no repository source, so they get no provenance fields/badges.
- `catalog.ts` re-exports the provenance helpers (`VENDOR_RULES`, `classifyProvenance`, `inferVendorRule`, `officialVendorRuleForPublisher`, `publisherFromRepoId`, `resolveVendorHint`) for tests and tools.

### Download lifecycle

Steps 1–5 describe model (`repo`/`url`) tasks; `bundle` plans share the queue and verification machinery but are covered separately below.

1. `enqueue()` resolves and sanitizes the plan, rejects duplicates of an active/paused/failed task with the same key, reserves a unique model id, creates a `queued` task, persists it and calls `pump()`.
2. The model-lane worker takes the next queued model task. For each file it ensures `partial/<taskId>/<index>.part`, then requests the URL with `Range: bytes=<offset>-` when some bytes exist.
   - `206` is accepted only when `Content-Range` starts at the expected offset and its total matches; `200` truncates/restarts that file; `416` is handled as a failed attempt; redirects are followed manually (max 5) and auth is recomputed per hop; a per-source error can fall through to the next pinned source (curated).
   - Downloads stream to disk with a connect timeout and an idle timeout; progress, speed and ETA are sampled and persisted at a throttled interval.
3. After all bytes arrive, verification runs for **each file** — the main model and, for a vision variant, the paired `mmproj`: exact byte size against the plan (when known), SHA-256 against the expected digest (if known), and the `GGUF` magic at offset 0. A failure removes the bad partial and reports an error; the task can be retried. Direct URL downloads have no expected size; the received size is recorded and the GGUF magic is always required.
4. On success, every plan file is moved (rename, copying across devices if needed) into `models/<modelId>/<relative path>` with its plan-assigned role; the model is registered in `models.json` with `managed: true`, the source and license metadata, `inputModalities: ['text','image']` for vision variants (otherwise `['text']`), `primaryFile` = the main model and `sizeBytes` = sum of all files; the partial directory is cleaned and `onModelsChanged` → `llm/models-updated` + compaction sync fires.
5. `pause`/`resume`/`cancel`/`retry`/`dismiss` are validated against the current status. Pausing aborts the active transfer and keeps the partial file; resume re-queues it (Range continues); cancel removes task/partial; retry resets an errored task; dismiss removes a finished/errored task record.

Concurrency and crash-safety: one model worker plus one bundle worker, atomic JSON writes (`writeJsonAtomic`), `.part` files for model downloads, in-place bundle targets, and the guard that a model directory is only created after verification all keep restarts safe. A task's persisted plan is re-validated on load; malformed entries are dropped rather than trusted.

### Attached asset bundles

`src/host/bundles.ts` holds the preset table. The current (and only) preset is `STRATA_QWEN4_BUNDLE`: id `qwen4-strata-8gb`, fixed task id `bundle-qwen4-strata-8gb`, non-installed modelId `qwen4-35b-a3b-strata-8gb`, name `Qwen4-35B-A3B · Strata 8GB 套件`, targetDir `qwen4-8gb-strata`, source label `Hugging Face`, quant `UD-IQ4_XS`, vendor `Strata 8GB`, and six pinned files (35,580,272,742 bytes total) — the Strata Windows CUDA13 engine archive and installer, the `MTP` Q8_0 draft head, `mmproj-F16`, and two `UD-IQ4_XS` shards. URLs are fixed upstream URLs: `hf-mirror.com` for the MTP head, `mmproj` and shard 2 (`unsloth/Qwen4-35B-A3B-GGUF`), ModelScope for shard 1, and GitHub `Niko1221/Strata` release `v0.2.34` for engine/installer. The `HF_ENDPOINT` / `MODELSCOPE_ENDPOINT` overrides do not rewrite them. The engine archive is stored as downloaded; a separately extracted `engine/strata-engine-0.1.84-cuda13/` directory is not part of the six files.

- **Adoption.** `init()` runs `adoptPresentBundles()` before pumping. For each preset whose id is not yet in the `downloads/bundles.json` marker (`{ version: 1, adopted: [...] }`), if the bundle root exists under `dataDir` and no task with the fixed id or same bundleId is in the queue, it inserts a `queued` task with a `bundle` plan (logging `已接入附加下载任务…`). It then adds the preset id to the marker. If the folder is absent the preset is not marked, so a folder created later can still be adopted at a subsequent init. Once marked, cancel or dismiss never recreates the task. A fresh data dir with no such folder gets no bundle task, and only presets in `BUNDLE_PRESETS` are eligible.
- **Validation.** A restored `bundle` plan is accepted only when its `bundleId` matches `^[a-z0-9][a-z0-9-]{1,60}$`, its `targetDir` is a safe relative path that resolves inside `dataDir` and whose first path segment is not `models/`, `partial/`, `downloads/`, `logs/` or `runtime/`, it has 1–64 files, each file path is safe/relative, normalizes uniquely (case-insensitively) and resolves inside the bundle directory, each size is a positive finite number, each SHA-256 is 64 hex digits and each URL parses as `http`/`https` with no username or password. Invalid plans are dropped rather than trusted.
- **Transfer and verification.** Bundle bytes stream directly into `<bundleRoot>/<relative path>` (not `partial/<taskId>/…`). A file already at the expected size is skipped; a larger file is removed and restarted; a smaller file resumes with `Range: bytes=<offset>-` (206/200 handling is shared with model files, including per-hop redirect auth). After all bytes arrive every file is checked for exact size and pinned SHA-256. `GGUF` magic is intentionally **not** required because the kit includes a `.tar.gz` engine archive and a `.exe` installer. Completion marks the task `completed`, fills `filesDone`, drops the plan as completed model tasks do, and logs `附加套件已下载并校验完成…`. No file is moved or installed into `models/`, no `ModelStore` record or model directory is created, the provider/model selector is unchanged, and `onModelsChanged` is not called. The plugin never extracts the archive or runs the installer.
- **Lanes and actions.** `pump()` starts at most one model task (`current`) and one bundle task (`currentBundle`); the two lanes are independent, so one model download and one bundle transfer can run concurrently (at most 2 total). `dispose` aborts active work and parks it `paused`; resume re-queues it and Range continues; `waitForIdle()` covers both lanes and queued work. `cancel` aborts and deletes the task and removes only bundle files whose size is below the pinned size, leaving completed files (and any separately extracted engine) in place. `dismiss` (only completed/error) removes the record and keeps all bundle files. The existing download-list row shows the preset name, meta `Hugging Face · UD-IQ4_XS · Strata 8GB`, progress/speed/ETA, `文件 x/6`, and the usual pause/resume/cancel/retry/dismiss actions; on completion it shows 已完成 / 移除记录.

### Local import (including mmproj)

`importLocalGguf()` registers files by absolute path and never copies, moves or deletes them:

- `path` must be an absolute `.gguf` file; the main file must be at least 1 KiB, have a `GGUF` magic header, and must not be named like a projector (`mmproj` / `projector` in the basename).
- `mmprojPath` is optional. When blank or omitted, the result is the same text-only import as before. When present it must be an absolute `.gguf` file, exist, be ≥ 1 KiB with a `GGUF` header, differ from `path`, and its basename must contain `mmproj` or `projector`.
- Conflicts are rejected with `409 ALREADY_IMPORTED`: the same main path already imported (even if that old record is text-only — no silent upgrade), or a projector that is already attached to another model. Pass the main model and projector together in a new request to register a vision import.
- The stored record has `files: [{ role: 'model', path, sizeBytes }, { role: 'mmproj', path, sizeBytes }]`, `primaryFile` = main model, `sizeBytes` = sum, `managed: false`, and `inputModalities: ['text', 'image']` when a projector is present (otherwise `['text']`). The attachment checks, GGUF header probe and native-context clamping of the main model are unchanged.

## 7. Runtime lifecycle

### Detection

`findRuntimeCandidates()` expands, in priority order: `config.runtime.executable` → `DSH_LLAMA_SERVER` → `$DSH_HOME/tools/llama-*/llama-server(.exe)` (newest build first; also `bin/`) → installs under `<dataDir>/runtime` → `PATH`. Configured values may be a file, an executable name missing `.exe` on Windows, or a directory. Each candidate is executed with `--version` (5 s timeout) and its version/build parsed; the first runnable candidate wins. A failed candidate does not block later ones. Detection never starts the router.

### Router startup

`ensureRouter()` lazily starts a single router (all lifecycle mutations are serialized through a promise chain):

1. Write `<dataDir>/runtime/models.ini` from the current store:
   `version = 1`, `[*]` with `reasoning-budget = 0`, and for each model a `[<id>]` section with `model = <absolute path, forward slashes>`, `ctx-size = <contextWindow>`, `reasoning-budget = 0`, and — when the model has a `role: 'mmproj'` file (curated/downloaded vision variants and local imports with `mmprojPath`) — `mmproj = <absolute projector path, forward slashes>`. `toPresetPath()` rejects control characters that could inject preset sections.
2. Pick a free loopback port and `randomBytes(24).toString('base64url')` as the API key (fresh per start).
3. Spawn `llama-server` with:
   `--models-preset <models.ini> --host 127.0.0.1 --port <port> --models-max <maxLoadedModels> --models-memory-margin <memoryMarginMiB> --no-webui --api-key <key> [runtime.extraArgs…]`
   Working directory: `runtimeDir`; stdout/stderr append to `logs/runtime.log`; platform-specific process-tree options are used so the whole tree can be terminated.
4. Poll `/health` (unauthenticated) and authenticated `GET /models` until healthy, within `runtime.startupTimeoutSeconds`; seed model states from the response. If the process exits or times out, the error is reported with a safe excerpt and the log path.

`RuntimeInfo` intentionally never exposes the router URL or key. `ensureModelLoaded()` is the only path that returns `{ baseUrl, apiKey }` to the adapter; logs redact the key.

### States and actions

The router reports per-model state (`loaded`, `loading`, failed exit code, …). `LocalModelsRuntime` maps that into `RuntimeModelStatus` (`unloaded | loading | loaded | sleeping | error | missing`) and keeps a state entry with a message. `refresh()` re-reads `/models` and health for polling; `states()` is the cheap in-memory view used by `GET /state`. If the router exits unexpectedly, every non-unloaded state becomes `error`.

- `startModel(id)` → `ensureModelLoaded(id)`.
- `stopModel(id)` → `POST /models/unload?wait=1` and waits until the router reports unloaded (or terminates the router if it times out).
- `ensureModelLoaded(id, signal)`: validates the model exists and its files exist — for a vision model this includes the `role: 'mmproj'` projector (a missing projector sets an error state and throws `MODEL_FILE_MISSING`); returns immediately on the fast path if the router already reports `loaded`; otherwise asks the router to load. Concurrent loads for the same id share one in-flight operation; cancelling a caller's wait does not cancel the underlying load. If a model was installed after the router started and is missing from the preset, the preset is rebuilt and the router restarted before retrying. Loading is followed by polling `/models` until `loaded`, `failed`, timeout, router exit or disposal; failure diagnostics are extracted from the recent `runtime.log` (e.g. out-of-memory, unsupported-architecture or mismatched/missing-projector lines). The model is now reachable at the returned authenticated endpoint.
- `reloadModels()` recomputes `models.ini` and restarts a running router.
- `unloadAll()` / `dispose()`: unload all models (or terminate the tree), release state, and remove the generated preset. Windows termination uses `taskkill /T /F`; POSIX uses process groups/signals, with a timed fallback. Disposal is also hooked into the plugin's effect cleanup together with `DownloadManager.dispose()` and `RuntimeInstaller.dispose()`.

`/v1/chat/completions` itself is not proxied by the plugin; the adapter talks to the router directly over loopback with the per-start key and DSH attribution headers.

### Runtime installer

`RuntimeInstaller` installs the pinned **b13146** assets from the manifest in `runtime-manifest.ts`:

- Supported: Windows x64 (Vulkan → CPU), Linux x64 (Vulkan → CPU), macOS arm64/x64 (one archive each). Backend `auto` means the candidate list is Vulkan first, CPU second; if an asset fails at any stage, the next candidate is tried.
- Downloads come only from the pinned GitHub URLs / asset API URLs; every redirect hop is checked against `RUNTIME_DOWNLOAD_HOSTS` (`github.com`, `api.github.com`, `release-assets.githubusercontent.com`, `objects.githubusercontent.com`). The size and SHA-256 are checked against the manifest **before** extraction; a mismatch aborts.
- Downloads and extraction happen in a private `runtime/.install-<random>/` work directory. zip and tar.gz are extracted with `fflate` after normalization: absolute paths, `..`, drive letters, and escaping symlinks/hardlinks are rejected; the archive wrapper directory is stripped and POSIX executables are made executable.
- The staged tree is swapped into `runtime/llama-b13146/` only after everything succeeds (an existing install is backed up and restored on failure). A `.dsh-runtime.json` marker records asset id, digest, tag, platform and executable; a later `install()` reuses a valid installation. `cancel()` aborts and cleans only the work directory.
- Status progresses through `idle → checking → downloading (0.02–0.85) → verifying (0.87) → extracting (0.90) → finalizing (0.97) → ready (1.0)` (or `error` / `cancelled`). `/state` merges `installInProgress`, `installProgress` and `installError` into `RuntimeInfo`.
- After a successful install, `index.ts` re-runs `runtime.detectRuntime()` so the new binary is picked up without a DSH restart.

## 8. LLM adapter and the `local-models` route

`index.ts` calls `ctx.llm.registerAdapter([config.provider], adapter)` inside an effect. `LocalModelsAdapter extends LlmAdapter` from `@deepseek-ai/dsh-llm`:

- `providerInfo(provider)` → `{ id: provider, name: providerName }`.
- `listModels(provider)` → every installed model (loaded or not), with `provider`, `id = model.id`, `name`, optional `description`, and `inputModalities` from `modelInputModalities(model)` — `['text']` for text-only models, `['text', 'image']` when the model has image input (a paired `mmproj` / advertised modality). This reads only the in-memory store: no I/O, no runtime calls.
- `resolveModel(provider, id)` → the same fields plus `context: { contextWindow }` and `defaultMaxTokens: maxTokens`; throws `LlmError(…, 'UNKNOWN_MODEL')` if the model is not installed. It never loads weights or starts a process.
- `stream(options)`:
  1. Creates a linked `AbortController(signal)`; looks up the model; `runtime.ensureModelLoaded(id, signal)`.
  2. Builds the body with `prepareChatRequest()` (see below) and POSTs to `<router>/v1/chat/completions` with `authorization: Bearer <endpoint.apiKey>`, `content-type`, `accept: text/event-stream`, and DSH's `attributionHeaders()`.
  3. Non-2xx responses are classified (`401/403`, `404`, `429` with `Retry-After`, `5xx`, network errors, …) into DSH `LlmFailure`s via `parseHttpFailure`/`classifyHttpFailure`. A JSON error body is handled as a failure. SSE is parsed (including `event: error` and `data: [DONE]`); each OpenAI chunk is translated into DSH `StreamChunk`s (text `block-start`/`delta`/`block-end`, reasoning blocks, tool-call blocks with JSON-string arguments and stable ids, usage).
  4. `closeChunks()` closes every open block; usage (when captured) is emitted; then exactly one `finish` chunk is emitted with the finish reason. The whole body is wrapped in a `try/catch` so abort, HTTP errors, malformed SSE and mid-stream failures still yield closed blocks + one terminal `finish`; errors are normalized (abort → `aborted`, etc.).

Message mapping (`history.ts`):

- **light**: only genuine user input and source-less request inputs, stripped of `<system-reminder>` blocks; a short `system` message from `lightSystemPrompt` (or a caller-supplied one-shot `system`); system/developer/tool messages and tool traffic are dropped; no tools are sent.
- **standard**: folds all system/developer instructions (in order) into one leading `system` message; keeps user/assistant text and tool calls, tool results, and the active `tools` schemas. Reasoning blocks are not replayed into local history. Non-text content becomes deterministic placeholders.
- `max_tokens` is the request's `maxTokens` when supplied, otherwise the model's remembered `maxTokens`; `temperature` and non-empty `stop` sequences pass through when supplied. No other sampling fields are added.

### Vision and image input

- **Detection.** `supportsImageInput(model)` / `modelInputModalities(model)` in `history.ts`: explicit `inputModalities` wins; older records without the field fall back to "has a `role: 'mmproj'` file". Text-only models take the old synchronous `buildChatRequest()` path, where images become deterministic placeholders (`[image]`, `[image omitted]`).
- **Attachment service.** `index.ts` injects the optional `attachments` service (with `webServer`-style try/catch) and hands the adapter a `resolveAttachments: () => AttachmentStoreLike | undefined` callback. The adapter still never opens image files itself: for a vision model with retained user images it calls `prepareChatRequest()` → `prepareImageUrls()`, which asks the service for `readImageRequest(ref, target, signal)`.
- **Budgets.** `IMAGE_REQUEST_LIMITS`: longest side ≤ **1280 px**, total pixels ≤ **1280 × 1280**, hard encoded-byte limit **4 MiB**, preferred target **3 MiB**. `imageRequestTargetFor()` scales the requested width/height proportionally from the attachment's dimensions (never enlarging) and passes the byte budgets to `readImageRequest`. Only retained images in user messages that are eligible for the selected mode are read; offloaded images and images in assistant/system/developer/tool history degrade to placeholders.
- **Wire format.** Each resolved image becomes `{ type: 'image_url', image_url: { url: 'data:<mediaType>;base64,<…>' } }` inside the user message content, alongside text parts; image-free requests stay plain strings. Both Light and Standard modes forward eligible user images; Light still sends no tools/system/developer history.
- **Failure and degradation.** If a vision model request contains images but the `attachments` service is missing, lacks `readImageRequest`, returns no usable bytes/media type, or reading fails, `prepareImageUrls()` throws a clear `LlmError(..., 'UNSUPPORTED_CONTENT')` (surfaced as a terminal error `finish`) — the plugin does not silently drop the image or fall back to text. No images → normal text path. Text-only models never call the attachment service.
- **Local only.** The resulting data URL is sent to the loopback `llama-server` in the chat-completions body; it is not logged, persisted by this plugin or forwarded anywhere else.

The adapter starts no processes and logs no prompt or image content. Models are announced to DSH via `llm/models-updated`; the selector resolves metadata (including `inputModalities`, which is what lets DSH offer image attachments for that route) through `listModels` + `resolveModel`.

### Compaction compatibility bridge

`compaction-basic` defaults to a 65,536-token `headroomTokens`, which is negative for an 8K-context local model. Switching an existing session to such a model can fail with `MODEL_SWITCH_COMPACTION_FAILED` before this adapter is reached.

`index.ts` injects the optional `configEditor` service and defines `scheduleCompactionSync()`, a best-effort attempt to keep generated policies in step. It is triggered by (a) `notifyModelsUpdated()` after the installed-model set changes, and (b) `onStateRead()` from `GET /state` (the settings page polls it) — **not** from the plugin's startup transaction, because DSH's ConfigEditor rejects edits queued from inside the loader/HMR transaction. `scheduleCompactionSync()` only schedules when the model signature `(id, contextWindow, maxTokens)` differs from the last successful run; a failed run leaves the signature unchanged so a later trigger retries. Transient conflicts are retried (nested-HMR errors in `index.ts` with 800 ms × attempt backoff; "entry no longer available/active" inside `syncCompactionPolicies()` with 500 ms × attempt backoff, up to 4 attempts), and persistent errors are logged through a de-duplicated warning.

Eligibility is checked first in `syncCompactionPolicies()`:

- the `configEditor` must be present and a `compaction-basic` row must be found by `id: compaction-basic` or module name `@deepseek-ai/dsh-compaction-basic` in `editor.configuration()`;
- the row must be **top-level and live**: `entry.fiber !== undefined`. ConfigEditor only addresses top-level profile rows. DSH Desktop 0.3.0-rc.3 embeds `compaction-basic` inside agent-preset plugin lists (inside a `compaction` group: `preset-standard`, `preset-ptc`, `preset-cordis`, …), where entries have no live fiber; those are left untouched and the function returns `false` silently.

When eligible, for every installed model with `contextWindow − maxTokens ≥ 512` it writes an exact policy into the effective `compaction-basic` configuration:

- `provider` = configured provider, `model` = model id;
- `headroomTokens = min(2048, max(64, floor((contextWindow − maxTokens) × 0.2)))`;
- `maxTokens = max(64, min(maxTokens, 1024, floor(contextWindow / 8)))`;
- `thresholdRatio = 0.8`, `retainRatio = 0.16`.

`mergeCompactionConfig()` keeps every policy whose `provider` differs (and all other compaction fields), replaces only entries for this provider, and appends the freshly computed set. If the effective config already matches, no edit is issued. Models whose `contextWindow − maxTokens < 512` are skipped because no valid budget exists. On the default DSH Desktop composition the bridge is therefore a no-op: the README tells users to start a new conversation with the local model when a switch fails, or to add manual `modelPolicies` as an advanced option.

## 9. Security and failure boundaries

- **Trusted code, untrusted data.** Model repositories are data sources only: `.gguf` files are fetched; repository scripts, READMEs and binaries are never executed by the plugin. The attached Qwen4 Strata bundle additionally downloads a pinned Strata Windows CUDA13 engine archive and installer from the GitHub `Niko1221/Strata` release into `<dataDir>/qwen4-8gb-strata/`; the plugin only stores and verifies those bytes — it never extracts, executes, installs or loads them. GGUF files — main weights **and** `mmproj` projectors — are still untrusted input to llama.cpp when loaded; bundle GGUF files are not passed to llama-server by this plugin (see SECURITY.md).
- **Paths.** Every model-relative path from a plan or archive is normalized and validated (`isSafeRelativePath`); managed deletion is confined to `modelsDir`; imports must be absolute `.gguf` files; archive extraction rejects escapes. Bundle plans must stay in a safe relative target directory under `dataDir` whose top-level directory is not `models/`, `partial/`, `downloads/`, `logs/` or `runtime/`, with unique file paths resolving inside that directory; restored plans are re-validated and invalid ones dropped.
- **Network.** Catalog and download requests validate URLs and origins; redirects are followed manually with an allow-list (runtime installer) or per-hop auth recomputation (downloads) so tokens never leak to a different host. Download URLs come from the Host's catalog plan (or the static bundle preset), not from the browser; restored bundle URLs must be credential-free `http(s)`.
- **Secrets.** The router key is random per start, never returned by `/state`, and redacted from logs. HF/ModelScope tokens, when set, are only sent to their configured origin (the HF origin is `hfEndpoint` → `HF_ENDPOINT` → `https://huggingface.co`; pointing it at a mirror changes where the token may be sent, so only configure a mirror you trust). Local files, prompts and request images are never sent to a third party by this plugin; image data goes only to the loopback llama-server as data URLs.
- **API surface.** One same-origin, authenticated prefix route on DSH's own server; no custom listener, no unauthenticated endpoints, no CORS widening. JSON bodies are bounded and validated; domain errors are mapped to stable codes and readable messages.
- **Failure isolation.** Installer failures never damage an existing runtime; download failures never install partial models; a failed bundle leaves only bytes in its target folder for retry/resume and never touches the model store; router crashes mark active models as errors and are surfaced in `/state`; compaction sync failures are logged only; optional services (`webServer`, `attachments`, `configEditor`) are injected and their absence is non-fatal — without `attachments`, text models keep working and image-bearing vision requests fail with `UNSUPPORTED_CONTENT`.

## 10. Known architectural limits

- One router process at a time; the downloader has one model lane and one bundle lane, so at most one model download and one bundle transfer can run concurrently (2 transfers); `maxLoadedModels` caps concurrently loaded models. The runtime is built around llama-server's router API, not a generic OpenAI-compatible server.
- Vision is limited to GGUF architectures that llama.cpp supports and to models with a compatible, auto-paired (or locally imported) `mmproj`. The plugin does not judge architecture compatibility up front; a missing projector makes file validation fail, and a mismatched projector surfaces as a model-load diagnostic from llama-server. Only one projector is auto-selected per variant (no manual picker). Video/audio input, image editing/generation and training are out of scope. Request images are capped by `IMAGE_REQUEST_LIMITS`; non-user/offloaded images remain placeholders. Text-only models and old records without `inputModalities` still advertise `['text']`.
- **Provenance labels are rule-based.** `publisherKind` and `modelVendor` come from the fixed `VENDOR_RULES` registry and name/repo-id patterns; new or unknown vendors are left without `modelVendor` (online) and always `community`, and curated entries with an unknown brand keep the supplied label but are not `official`. The badges are not a platform certification, quality rating or safety review; `community` does not imply malicious or poor quality. The legacy `vendor` field and the `vendor` search-parameter name remain for wire compatibility only. Installed provenance is derived on read and not persisted in `models.json`.
- **Minimum-memory hints are lower bounds, not measurements, and only model-scope sizes feed them.** `estimateMinMemoryBytes()` only knows a curated recommended-variant size or one quantization variant's file size (plus paired `mmproj`), so it omits the configured context window, KV cache, image tokens, GPU layers/backend, drivers and other processes. `machineMemoryFit()` compares with reported VRAM or else total RAM; `tooLarge` is advisory, never gates a download/start, and no hardware change is needed to use the page. Online repository totals (`sizeScope: 'repo'`) are labelled **Repo total** and never produce a fit/warning; Qwen4 Engram rows show informational **Full load** chips, not a minimum-VRAM requirement, and the plugin's default llama-server does not enable tiered offload. Unknown hardware/size simply produces no hint.
- **Attached bundles are download-only sidecars.** Only presets in `BUNDLE_PRESETS` are eligible; the current preset is the Qwen4-35B-A3B Strata 8GB kit. Adoption happens once at init only when its folder already exists and the id is not in `downloads/bundles.json`; there is no API or UI to submit a bundle plan, and cancel/dismiss do not re-adopt it. Bundle files stay outside the model store and never enter `models.json` or the provider; verification is size + SHA-256 without GGUF magic. The plugin never extracts/installs/runs the Strata engine or installer, converts the GGUF trunk/pack or loads Qwen4 via llama-server. The 8 GB VRAM + 32 GB RAM + NVMe + Strata 0.1.74 benchmark belongs to the upstream community route; this repository makes no claim that the kit runs on 15 GB-RAM machines. The pinned engine/installer are unexecuted third-party binaries, and SHA-256 matching is not a safety audit.
- Reasoning budget is forced to 0 in the generated preset; reasoning chunks are still parsed if a build emits them.
- The LLM adapter caches nothing; every call reads the in-memory `ModelStore`, and `GET /state` calls `runtime.refresh()` (a cheap loopback probe) on each poll.
- The browser page relies on polling `/state` for task progress and runtime status; there is no push channel.
- Compaction-policy sync is deliberately limited: it only runs when DSH's optional `configEditor` is present **and** the profile exposes a top-level, live `compaction-basic` row whose entry has a fiber. DSH Desktop 0.3.0-rc.3 embeds `compaction-basic` in agent presets (nested, no live fiber), so the bridge safely skips there; switching an existing large conversation to a small-context local model can still fail with `MODEL_SWITCH_COMPACTION_FAILED`. The workaround is a new conversation with the local model, or manual `modelPolicies` (README → Compaction compatibility).
