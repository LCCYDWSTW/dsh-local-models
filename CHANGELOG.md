# Changelog

All notable changes to `dsh-local-models` are documented here. Versions follow
[Semantic Versioning](https://semver.org/); the release tag is `v<version>`.

## 1.3.1 — 2026-12-20

Fixes missing thinking controls for Qwen3.5. 1.3.0 recognized only Qwen4, so a
user who selected Qwen3.5-4B saw no thinking row. 1.3.1 adds Qwen3.5's binary
`enable_thinking` switch as DSH's native **关 / 开** selector, sends it
explicitly per request (off by default), and caps Qwen3.5 thinking at 512
tokens so the answer still fits the default 1024-token reply. Qwen4's four
levels, Qwen3-VL's exclusion and the 1.3.0 organization/standard-mode work
are unchanged.

### Added

- **Qwen3.5 thinking selector (关 / 开)** — `reasoningFamily()` in
  `src/shared/reasoning.ts` now detects `qwen4` and `qwen35` (regex
  `/qwen[\s._-]*3[\s._-]*5(?!\d)/` on name/family). `reasoningLevelsFor()`
  returns `['off', 'high']` for Qwen3.5; `reasoningEffortName()` labels its
  two states 关/开; `isToggleReasoningModel()` is true. `supportsReasoning()`
  now covers both families, so `resolveModel()` advertises DSH's native
  reasoning selector with exactly `off` (关) and `high` (开) for Qwen3.5 —
  no low/medium/high tiers, because Qwen3.5's chat template has no
  `reasoning_effort` support (`supports_reasoning_effort=false`). A per-model
  default is set in **整理 / Organize** (关/开 buttons) and exposed as
  `defaultEffort`; older records default to 关.
- **`chat_template_kwargs.enable_thinking` wire control** —
  `OpenAiChatRequest` gets `chat_template_kwargs?: { enable_thinking?: boolean }`.
  `reasoningRequestFields()` now returns
  `chat_template_kwargs: { enable_thinking: boolean }` for Qwen3.5: **开 /
  `high` → true**; 关 / `off`, a legacy/absent default and any tier Qwen3.5
  does not offer → **explicit `false`**. Explicit false matters because
  b13146's template/server default is on. Qwen4 keeps `reasoning_effort`
  (`QWEN4_SERVER_EFFORT`: 关→`none`, 低→`low`, 中→`high`, 高→`xhigh`).
- **`QWEN35_THINKING_BUDGET = 512`** — Qwen3.5's binary switch has no effort
  levels. With unlimited thinking and the default `max_tokens = 1024`, a test
  produced `finish_reason = length`, 1024 completion tokens, ~3,467 chars of
  `reasoning_content` and empty content (no answer). `buildModelsPreset()`
  now emits `reasoning-budget = 512` for Qwen3.5 (leaving room for the
  answer), `reasoning-budget = -1` for Qwen4 and `0` for all other models.
- **UI and locale copy** — Qwen3.5's Organize default buttons use 关/开 via
  new locale keys `installed.reasoning.on` / `installed.reasoning.onHint`
  (en: On); `installed.card.reasoningHint` now says 思考选项 / thinking
  options instead of 思考强度. The composer's DSH-native selector is what
  exposes 关/开 to users.
- **Tests** — two new tests (184 → **186**): `tests/adapter-raw.test.ts`
  (`Qwen3.5 models expose the binary enable_thinking switch as 关/开
  efforts`) and `tests/history.test.ts` (`reasoningRequestFields uses the
  Qwen3.5 binary chat_template_kwargs.enable_thinking switch`). The existing
  `tests/runtime-unit.test.ts` Qwen4-preset test was extended with Qwen3.5's
  `reasoning-budget = 512` and no-leak of the Qwen4 low-memory policy (no new
  test count).

### Changed

- **`/models/update` reasoning validation** — `api.ts` now checks
  `reasoningLevelsFor(model).includes(reasoningDefault)` rather than just
  `supportsReasoning(model)`, so a Qwen3.5 request with `low` or `medium` is
  rejected with `REASONING_UNSUPPORTED`. Qwen3.5 accepts only `off` / `high`;
  Qwen4 accepts all four.
- **Docs** — both READMEs, architecture, development, security policy and the
  new release notes describe 1.3.1; the 1.3.0 changelog entry is kept as the
  historical record.

### Fixed

- **Qwen3.5 thinking missing from the composer** — 1.3.0 recognized only
  Qwen4 (`supportsReasoning()` matched `qwen4`), so Qwen3.5-4B showed no
  thinking row. It now advertises 关/开.
- **Thinking would otherwise default on** — b13146's Qwen3.5 template/server
  default is on; every Qwen3.5 request now carries an explicit
  `enable_thinking: false` unless 开 is chosen (or saved as the default).
- **Thinking could consume the whole reply** — capping Qwen3.5's
  `reasoning-budget` at 512 leaves room for an answer under the default 1024
  `max_tokens`. Live test with budget 512 + `enable_thinking: true`, prompt
  “用一句话解释为什么天空是蓝色的。”, `max_tokens = 1024`: 9.5 s,
  `finish_reason = stop`, `reasoning_content` 1816 chars, final content 43
  chars (complete answer). With `enable_thinking: false`: short direct answer
  (~0.8 s), no reasoning.
- **Qwen3-VL still gets no fake options** — unchanged; its template reports
  `supports_reasoning_effort=false` and `enable_thinking` produced no
  reasoning.

### Verified

- **Tests — 186 total** (184 in 1.3.0 plus 2 in 1.3.1): **184 passed + 2
  skipped, 0 failed** on the release machine with no test GGUF environment
  set. Both skips are the opt-in real-runtime tests. A 186/186 run is not
  claimed. `adapter-raw` 33 (+1), `history` 15 (+1), `runtime-unit` 17
  (extended assertion); `store` 5, `catalog-parse` 19, `client.test.mjs` 28,
  `downloads` 18 and `provenance` 7 are unchanged. Client dictionary checks
  cover the new locale keys; no pixel-level review of the settings UI or the
  composer selector was performed (the selector was not visually inspected).
- `npm run typecheck` passes. The release workflow reruns build, tests and
  package verification for the `v1.3.1` tag.
- **Qwen3.5 templates inspected** — all four locally installed GGUF chat
  templates were read from GGUF metadata: `Qwen3.5-9B` and `Qwen3.5-4B`
  (unsloth) plus `Huihui-Qwen3.5-9B-abliterated` / `Huihui-Qwen3.5-4B-abliterated`
  (mradermacher) all contain `enable_thinking` and none contain
  `reasoning_effort` / `supports_reasoning_effort`.
- **Qwen3.5 live thinking test** — exercised on **Qwen3.5-4B official**
  (b13146, **4096-token test context**, `mmproj`, budget 512):
  `enable_thinking: true` produced
  `reasoning_content` and a final answer; `enable_thinking: false` produced a
  short direct answer. The other three templates were inspected only; same
  family inference is expected, but live thinking was not run on all four.
- **1.3.0 evidence retained** — the earlier four-model Qwen3.5 light smoke
  (all replied `在`) and the Qwen4 live run/thinking checks remain 1.3.0
  results; Qwen3.5 models are still not bundled.

### Limitations

- **Qwen3.5 thinking is a binary switch only** — 关/开 (`off`/`high`); no
  low/medium/high tiers. The template has no `reasoning_effort` support.
- **Live Qwen3.5 thinking was exercised on Qwen3.5-4B official only**; the
  other three templates were inspected, not run with thinking on/off.
- **Thinking adds latency** (the tested on request took 9.5 s) and reserves a
  512-token thinking budget on Qwen3.5; output quality is not guaranteed.
- **Qwen3-VL remains excluded** (no options), and **Qwen4's** four-level
  mapping and low-memory preset are unchanged.
- **Qwen3.5 is not bundled**, and the 30 GB UD-IQ4_XS / Strata kit remains
  download-only and unrun.
- **No visual review** of the new settings buttons or composer thinking
  selector; no screenshot-based verification is claimed.

## 1.3.0 — 2026-12-20

Custom model organization, a thinking-effort selector for Qwen4, a Qwen4-only
low-memory runtime preset, and a standard-mode context guard. Installed models
can now be grouped into user-defined categories, renamed, hidden from the
native selector and given a default Qwen4 thinking level; category chips and
the selector-visibility checkbox sit directly on each installed card, and
completed download records collapse behind a summary. Standard mode now
requires at least 32K context, so 8K/4K models can no longer be set to it.

### Added

- **Custom model organization** — new optional persisted `InstalledModel`
  fields: `category?: string`, `showInSelector?: boolean` and
  `reasoningDefault?: ReasoningLevel` (`'off' | 'low' | 'medium' | 'high'`).
  `models.json` also stores a top-level `categories: string[]` in display
  order; legacy files without it hydrate to `[]` (no categories are
  pre-created). Category names are trimmed, 1–32 characters, unique
  (case-insensitively) and reject the reserved `未分类` / `uncategorized` /
  `ungrouped`; display names are trimmed to 1–80 characters without control
  characters. (Committed as `71e7d3d`; quick chips and visibility came in
  `5a7863e`.)
- **New Host API routes** — `POST /models/update` (`ModelUpdateRequest`:
  `{ id, name?, category?, showInSelector?, reasoningDefault? }`) renames a
  display name, sets/clears a category (`''`/`null` clears it), toggles
  `showInSelector` and sets the Qwen4 default thinking level. `POST
  /categories/action` (`CategoryActionRequest`) supports `create`, `rename`
  and `delete`. Renaming a category moves every model assigned to it;
  deleting a category unassigns its models (they stay installed and their
  files are untouched); duplicate/reserved names are rejected. Unknown
  categories return `CATEGORY_NOT_FOUND`, duplicates `CATEGORY_EXISTS`, an
  unsupported effort `REASONING_UNSUPPORTED`. `LocalModelsState.categories`
  is returned by `GET /state`.
- **Native model selector** — `LocalModelsAdapter.listModels()` omits models
  with `showInSelector === false`, sorts by the saved category order
  (uncategorized last, then store order) and adds a DSH-native
  `badge = { text: category, tone: 'neutral' }` beside the model name.
  `resolveModel()` still resolves hidden models for existing sessions.
- **Settings UI: grouped cards and category manager** — installed models are
  grouped under category headers; **管理分类 / Manage categories** opens an
  inline manager for create/rename/delete. The last UI commit (`5a7863e`)
  added per-card one-click **category chips** (no `<select>` dropdown) and a
  directly visible **在模型选择器中显示 / Show in model selector** checkbox.
  The **整理 / Organize** panel now only holds display-name editing and, for
  Qwen4, the default thinking level; the old category dropdown and the
  hidden-in-organizer checkbox were removed. Hidden models stay installed
  and the tab shows a hidden count.
- **Collapsed download records** — active tasks are still shown at the top;
  completed records collapse into an expandable `<details>` summary
  (`已完成 N 条下载记录` / `N completed download records`). Removing a
  record never deletes model files.
- **Qwen4 thinking levels** — for models whose `supportsReasoning()` returns
  true (currently only the Qwen4 family, matched by name/family),
  `resolveModel()` advertises DSH's native reasoning selector through
  `LlmResolvedModelInfo.reasoning`: efforts **关 / 低 / 中 / 高** (ids
  `off` / `low` / `medium` / `high`), defaulting to the saved
  `reasoningDefault` or `off`. `reasoningRequestFields()` in `history.ts`
  adds the per-request OpenAI-compatible `reasoning_effort` field.
  `QWEN4_SERVER_EFFORT` maps 关→`none`, 低→`low`, 中→`high`, 高→`xhigh`
  because Qwen4's chat template rejects `medium` (HTTP 400) and accepts
  `low` / `high` / `xhigh`. Verified against b13146 + Qwen4 UD-IQ2_XXS:
  `none` produced no reasoning, `low`/`high` produced reasoning, and raw
  `medium` returned HTTP 400. Qwen3-VL's current template reported
  `supports_reasoning_effort=false` and no reasoning on `enable_thinking`;
  it is deliberately not offered fake effort options.
- **Qwen4 low-memory preset** — `buildModelsPreset()` now adds a
  Qwen4-gated (`isQwen4Model()`) per-section policy: `load-mode = mmap`,
  `lazy-mode = on`, `override-tensor = per_layer_token_embd=CPU`,
  `n-gpu-layers = 99`, `n-cpu-moe = 41`, `moe-cache-mib = 2048`, `fit = on`,
  `fit-target = 512`, `cache-type-k = q8_0`, `cache-type-v = q8_0`,
  `parallel = 1`. Other models keep the default placement.
- **Standard-mode context guard** — new shared
  `MIN_STANDARD_MODE_CONTEXT = 32768` and `canUseStandardMode()` in
  `src/shared/model-mode.ts`. A real DSH standard-mode request measured about
  24,188 tokens (full prompt + tools) against an 8K-context Qwen3-VL and
  failed with `CONTEXT_WINDOW_EXCEEDED`, so a model below 32K can never serve
  standard mode. `POST /models/action` with `setMode: 'standard'` now rejects
  such models with `STANDARD_MODE_CONTEXT_TOO_SMALL`; the UI disables the
  **标准** button with the note `标准模式需 ≥32K 上下文` and a detailed
  tooltip; legacy persisted `mode: 'standard'` records on small-context
  models hydrate and auto-fallback to `light`, and newly added models are
  normalized the same way.
- **Actionable context-overflow text** — `withContextHelp()` in `adapter.ts`
  appends a Chinese hint to `CONTEXT_WINDOW_EXCEEDED` failures on both the
  HTTP and SSE error paths (mentions the model's `contextWindow`, starting a
  new conversation or shortening content, and that standard mode needs at
  least 32K).
- **Shared modules** — `src/shared/reasoning.ts` (`REASONING_LEVELS`,
  level names, `normalizeReasoningLevel`, `supportsReasoning`,
  `reasoningLevelsFor`, `QWEN4_SERVER_EFFORT`) and
  `src/shared/model-mode.ts` (`MIN_STANDARD_MODE_CONTEXT`,
  `canUseStandardMode`) are used by both Host and client.
- **Tests** — five new tests (179 → **184**): `tests/adapter-raw.test.ts`
  (category ordering, hidden-model omission, badge, Qwen4 reasoning and
  no-fake-options for Qwen3-VL/plain models), `tests/history.test.ts`
  (`reasoning_effort` mapping), `tests/runtime-unit.test.ts` (Qwen4 preset
  lines and per-model `reasoning-budget`), and two in `tests/store.test.ts`
  (category/metadata persistence through rename/delete/reload; the 32K
  standard-mode guard and legacy fallback).

### Changed

- **`reasoning-budget` is per model** — the generated preset no longer sets
  a global `reasoning-budget = 0`. Each section now gets `-1` for
  Qwen4/reasoning-capable models (thinking is driven per request through
  DSH's selector) and `0` for all other models. Default effort is saved per
  model and propagates through a model-catalog update; legacy records
  default to `off`.
- **`models.json` schema** — written as `{ version: 1, models, categories }`;
  `hydrateModel()` also normalizes small-context `standard` mode to `light`
  on load, add and update. Older files without `categories` or the new
  metadata fields remain valid.
- **Installed-card interaction** — the category select and the
  hidden-in-organizer checkbox were replaced by the quick chips and the
  always-visible show-in-selector checkbox (`5a7863e`); the organizer holds
  only the display name and the Qwen4 default thinking level.
- **Documentation** — both READMEs, architecture, development, security
  policy and the new release notes describe 1.3.0 and its limits. Historical
  1.2.2 and earlier changelog entries are left unchanged.

### Fixed

- **Standard mode is no longer offered on models that can never serve it** —
  an 8K/4K-context model previously could be switched to `standard` and then
  failed on the first request because the full prompt and tools alone are
  about 24K tokens. The UI now disables the toggle, the API rejects it, and
  legacy selections fall back to `light`.
- **Qwen4's `medium` template level is no longer sent as-is** — raw
  `reasoning_effort: "medium"` returned HTTP 400 from Qwen4's chat template;
  the DSH **中** tier now maps to `high` so no selectable option errors.
  **关** maps to `none`.
- **No fake thinking options** — Qwen3-VL's template reported
  `supports_reasoning_effort=false` and produced no reasoning when
  `enable_thinking` was toggled; it (and all non-Qwen4 models) expose no
  reasoning selector and keep `reasoning-budget = 0`.
- **Over-length prompts explain what to do** — `CONTEXT_WINDOW_EXCEEDED`
  responses (for example a long light-mode history) now carry the
  `withContextHelp()` Chinese suffix in HTTP and SSE error paths.
- **Legacy small-context `standard` records self-heal** — loading or
  updating such a record normalizes its mode to `light`; adding a new model
  as `standard` on a small context does the same.
- **Completed download records no longer crowd the Installed tab** — they
  collapse into a summary; removing a record still keeps model files.

### Verified

- **Tests — 184 total** (179 before + 5 new): **182 passed + 2 skipped,
  0 failed**. Both skips are the opt-in real-runtime integration tests
  (`tests/runtime.test.ts`, `tests/vision.test.ts`) because no test GGUF
  environment is set after the local models were cleared/relocated. A
  184/184 local run is not claimed. Per-file counts: `adapter-raw` 32
  (+1), `history` 14 (+1), `runtime-unit` 17 (+1), `store` 5 (+2); the
  client suite stays at 28 and its dictionary-completeness checks cover the
  new locale keys. There was no pixel-level visual review of the new UI.
- `npm run typecheck` passes. `npm run verify` passes (package preflight,
  52 text files scanned, 0 warnings). `git diff --check` is clean.
- **Qwen4 live run (author's machine)** — b13146, Vulkan, RTX 4060 Laptop
  8 GB VRAM, 15.2 GB RAM, Qwen4-35B-A3B UD-IQ2_XXS (two shards, `mmproj`
  excluded/text-only), 4096-token context, low-memory preset: loaded and
  replied; about 33 s load directly and ~4.1 GiB VRAM; a short cold request
  took ~48 s including load and a warm second short reply 1.1 s. Raw
  `medium` returned HTTP 400; `none` produced no reasoning, `low`/`high`
  produced reasoning. These are local observations, not a general guarantee.
- **Qwen3.5 live smoke** — b13146, 8K context, with `mmproj`:
  `Qwen3.5-9B` and `Qwen3.5-4B` (unsloth Q4_K_M) plus
  `Huihui-Qwen3.5-9B-abliterated` and `Huihui-Qwen3.5-4B-abliterated`
  (mradermacher Q4_K_M) all loaded and replied `在`; loads were about
  46 s / 10 s / 39 s / 9 s. They were installed locally via the plugin and
  are not bundled; this was light-chat smoke only.
- **Unchanged Strata kit** — the attached Qwen4-35B-A3B Strata 8GB preset is
  unchanged and still download-only. The 30 GB UD-IQ4_XS kit was not runnable
  on the author's machine, and the Strata engine/installer were not run.

### Limitations

- **Standard mode requires ≥32K context.** It is disabled for 8K/4K models
  and rejected by the API; `defaultMode: standard` is normalized to `light`
  for models below 32K. Existing small-context `standard` records become
  `light` on load.
- **Thinking options are Qwen4-only.** Qwen3-VL and other models expose no
  effort selector; reasoning chunks are still parsed if a build emits them.
  Qwen4's **中** maps to the template's `high` because `medium` is rejected.
- **Qwen4 needs a Qwen4-capable runtime.** b13146 works; older builds such as
  b12823 fail with `unknown pre-tokenizer type: 'qwen4'`. The plugin does
  not auto-download Qwen4 or auto-select a runtime for it; Qwen4 remains a
  user-installed model. Point `runtime.executable` at a capable build.
- **The Qwen4 low-memory preset is not a universal 8 GB guarantee.** The
  numbers above come from one RTX 4060 Laptop 8 GB / 15.2 GB RAM machine at
  4096 context with UD-IQ2_XXS; a different GPU, RAM or runtime can behave
  differently. The 30 GB UD-IQ4_XS kit and the Strata 8GB preset were not
  run.
- **Qwen3.5 was smoke-tested for light chat only** (reply `在`), with no
  standard-mode or thinking verification; these models are not bundled.
- **No pixel-level visual review** of the settings page was performed for
  this release; client tests cover logic/copy.
- **Categories have no defaults.** They are user-created and persist in
  `models.json`; deleting a category only unassigns models. Hidden models
  remain installed and are still resolvable for existing sessions.
- **The attached Qwen4 Strata kit remains download-only and was not run.**
  Its engine/installer are unexecuted third-party binaries; Qwen4 memory
  chips are still full-load figures, not a minimum-VRAM requirement.

## 1.2.2 — 2026-12-19

Corrects the online size and minimum-memory hints after a Qwen4 search card
showed “minimum VRAM ~1 TB”. Online search/detail sizes are whole-repository
totals; they are now labelled as such and never fed into the single-variant
fit estimate. Qwen4 Engram rows now show an informational full-load figure
instead of a minimum-VRAM warning. This release also ships the opt-in
`hfEndpoint` setting and fixes the Hugging Face size fallback.

### Added

- **`hfEndpoint` configuration** — `Config.hfEndpoint: string` (default `''`)
  sets the Hugging Face origin for live search, details and download URLs, so
  a mirror such as `https://hf-mirror.com` can be used when `huggingface.co`
  is unreachable. Resolution is plugin config `hfEndpoint` → `HF_ENDPOINT`
  environment variable → `https://huggingface.co`; `index.ts` passes a
  non-empty value into `CatalogService`, which also builds the first-party
  Hugging Face auth origin from it. The default row and a comment are in
  `cordis.patch.yml`; no secret is stored. (Committed as `4eb303d` after
  1.2.1 and first shipped here.)

### Fixed

- **Correction: the old Qwen4 “1 TB VRAM” warning was a size-scope misuse,
  not a real requirement.** 1.2.0 fed the online repository-total `sizeBytes`
  (932.9 GB for the reported ModelScope Qwen4-35B-A3B repository; another
  observed card showed 315.8 GB, and the observed search results ranged from
  about 38 to 932.9 GB) into the single-variant formula, producing a bogus
  “minimum VRAM ~1 TB” warning. Those numbers are aggregates across all
  quantizations/files, not one loadable file, and no such VRAM requirement
  is claimed for the 1 TB / 315.8 GB figures.
- **Explicit size scope on `CatalogModel`** — new
  `sizeScope?: 'model' | 'repo'`. `'model'` is one model variant (curated:
  the recommended quantization); `'repo'` is the whole-repository aggregate
  reported by online search/detail. `curatedModel` sets
  `sizeBytes = recommended.sizeBytes` with `sizeScope: 'model'`. HF
  `mapHfSearchItem` / `hfModelFromDetail` (detail reuses the mapping) set
  `sizeBytes = raw.gguf.totalFileSize` with `sizeScope: 'repo'`. ModelScope
  `mapMsSearchItem` / `msModelFromDetail` set `sizeBytes = raw.file_size` with
  `sizeScope: 'repo'`.
- **Hugging Face parameter-count fallback removed** — `raw.gguf.total` is a
  parameter count, not bytes. It is no longer used as a size; when only
  `gguf.total` is present, no size is shown.
- **No fit estimate from repository totals** — client
  `isRepoAggregateSize()` treats `sizeScope: 'repo'`, or a missing scope on
  `huggingface`/`modelscope` (older payloads), as an aggregate. `ResultCard`
  and `DetailHeader` compute no fit chip or note from aggregate sizes or
  from Engram-offload models. Online cards/details label the size
  **仓库合计 / Repo total** with the `catalog.detail.repoSize` tooltip
  (whole-repository total across all quantizations/files, not one
  quantization). Curated cards/details still use the model-scope
  recommended-variant size and warn when it exceeds the machine. The scope
  helper is in `src/client/pure.ts`; locale keys are
  `catalog.detail.repoSizeShort` / `catalog.detail.repoSize`.
- **Qwen4 Engram hints use full-load wording** — `isOffloadMoEModel()`
  detects ultra-sparse MoE (`qwen4` plus `a3b`/`35b`/`engram` in
  name/repoId/family, e.g. `Qwen4-35B-A3B`,
  `huihui-ai/Qwen4-35B-A3B-abliterated`). For those models `QuantList` labels
  the same size-plus-margin calculation **全量载入约 X 显存/内存** /
  **Full load ~X VRAM/RAM** in informational, non-warning style (no alert
  icon) instead of “最小显存约 X”. The detail view shows
  `catalog.fit.offloadHint`: it is a full-load estimate only; ultra-sparse
  MoE/Engram can tier experts/embeddings to RAM/SSD (community benchmark:
  8 GB VRAM + 32 GB RAM + NVMe + Strata 0.1.74), so it is not a minimum VRAM
  requirement, and the plugin’s default `llama-server` does not enable such
  offload. `QuantList` receives `offloadHint` from both `CatalogView` and
  `AddView`; it defaults to `false`.
- **Per-quantization rows remain authoritative** — online Qwen4 per-quant
  numbers come only from the repository detail list; for example a Q4_K_M
  row of about 31.2 GiB shows a ~35.9 GiB full-load chip, labelled as full
  load and not as a minimum VRAM requirement. Ordinary curated and
  per-quantization estimates keep `sizeBytes + max(15%, 768 MiB)` against
  VRAM (or RAM when no VRAM is reported). No 1 TB requirement is claimed,
  and none of this claims the 15 GB-RAM test machine can run the 35B model.

### Changed

- **Documentation** — both READMEs rewrite the minimum-memory/size-scope
  guidance, the Qwen4 examples and the FAQ; architecture, development,
  security, contribution guide, templates and release examples describe
  1.2.2. The 1.2.1 and earlier changelog entries and their historical counts
  are left unchanged.

### Verified

- **Tests — 179 total** (177 before + 2 new in 1.2.2):
  `tests/catalog-parse.test.ts` has 19 tests, including
  `online size is a repository aggregate; parameter counts never become byte sizes`;
  `tests/client.test.mjs` has 28 (was 27), including
  `repository totals never drive fit warnings; Qwen4 Engram hints use full-load wording`;
  `tests/provenance.test.ts` remains 7 and `tests/downloads.test.ts` 18.
- **Full local run** (real text runtime with `DSH_LOCAL_MODELS_TEST_GGUF` set;
  vision fixture absent because the old SmolVLM model had been removed from
  the test machine): **178 passed + 1 skipped, 0 failed** — the skipped test
  is the real vision integration.
- **CI-equivalent run** (no optional test models/fixtures): **177 passed +
  2 skipped** (the text and vision runtime integration tests skip). This is
  the expected CI result; the text+vision run was not repeated after the
  vision fixture was removed, so 179/179 locally is not claimed.
- `npm run verify` passes after the documentation update.
- The 1.2.1 bundle/adoption, runtime, provenance and vision verification
  claims in the entries below remain historical records; this release changed
  no runtime, download, bundle or provider behaviour.

### Limitations

- **Memory hints are still only lower bounds**, and now only model-scope sizes
  (curated recommended variant or one quantization row) feed them. They
  ignore context window, KV-cache growth, image tokens, GPU layers/backend,
  drivers and other processes. Engram/offload full-load figures are
  informational, not a minimum, and the default `llama-server` does not
  enable tiered offload. Nothing is blocked or changed by a hint.
- **Repository totals are not variant sizes.** Use the detail list for
  per-quantization sizes; a search-card “Repo total” cannot tell you whether
  one variant fits. `isOffloadMoEModel()` is a name-based rule set
  (`qwen4` + `a3b`/`35b`/`engram`), not a general offload-capability test.
- **Vision fixture not re-run** — the real vision integration test was
  skipped in the 1.2.2 local run because the SmolVLM fixture was absent; the
  1.2.1 vision verification remains the latest real-vision evidence.

## 1.2.1 — 2026-12-19

An optional attached asset-bundle download task for the community
Qwen4-35B-A3B Strata 8GB kit, shown in the existing download list beside normal
model downloads. The 1.2.0 provenance and minimum-memory-hint behaviour is
unchanged, as are the `local-models` provider, vision support, the
`llama-server` runtime and the conditional compaction bridge.

### Added

- **Attached asset-bundle presets** — new `src/host/bundles.ts` defines
  `BundleFilePlan`, `BundlePreset`, `BUNDLE_PRESETS` and
  `STRATA_QWEN4_BUNDLE`. A bundle is a fixed set of raw upstream files with
  relative paths, absolute URLs, byte sizes and SHA-256 digests; it is not a
  model and never enters `models.json`, `models/` or the model selector.
- **Qwen4 Strata 8GB preset** — id `qwen4-strata-8gb`, fixed task id
  `bundle-qwen4-strata-8gb`, non-installed modelId
  `qwen4-35b-a3b-strata-8gb`, name
  `Qwen4-35B-A3B · Strata 8GB 套件`, targetDir `qwen4-8gb-strata` (relative
  to dataDir), source label `Hugging Face`, quant `UD-IQ4_XS` and vendor
  `Strata 8GB`. The description names the wiseaser 8GB route: Unsloth
  UD-IQ4_XS + MTP Q8_0 + mmproj-F16 + the Strata Windows CUDA13
  engine/installer, downloaded to `qwen4-8gb-strata/` and not registered as
  an installed model. The six pinned files total **35,580,272,742 bytes**
  (≈33.14 GiB / 35.58 GB):
  1. `engine/strata-engine-0.1.84-windows-x86_64-cuda-cuda13.tar.gz` —
     532,961,619 B —
     `17ad9e29bb3670d3708f717fd2371aa0da441836ab61e0a35051c57bda917740`
  2. `engine/Strata-0.2.34-windows-x64-setup.exe` — 104,681,235 B —
     `fed079fb50131d6e96654a50648bc5dc18c7d3dd854b5df823032df44901466b`
  3. `models/MTP/mtp-Qwen4-35B-A3B-Q8_0.gguf` — 2,006,805,984 B —
     `09ee7bbed8eb6e8108c4d5eadbfb34f24e899a74ebae65a6675e7b0d660d7cf6`
  4. `models/mmproj-F16.gguf` — 899,283,200 B —
     `3805de49141d2695d7d399ec67766b9f9d9b5f7b00050c1f3e78b3793be77ac6`
  5. `models/UD-IQ4_XS/Qwen4-35B-A3B-UD-IQ4_XS-00002-of-00002.gguf` —
     11,520,258,240 B —
     `419b93856e79a6f2338160d98d3b6b75042c57786af92c3010405b7b808dc4b4`
  6. `models/UD-IQ4_XS/Qwen4-35B-A3B-UD-IQ4_XS-00001-of-00002.gguf` —
     20,516,282,464 B —
     `9ac1d6d207656af457571f7acd06896f0af1a71c40cd14ea1c99d2c1d2bd1832`
  Sources: `hf-mirror.com` for the MTP head, `mmproj` and shard 2
  (`unsloth/Qwen4-35B-A3B-GGUF`), ModelScope for shard 1 (same repository),
  and the GitHub `Niko1221/Strata` release `v0.2.34` for the engine archive
  and installer. The engine archive is not extracted by the plugin; a
  separately extracted `engine/strata-engine-0.1.84-cuda13/` directory is
  not part of the six files.
- **One-time adoption of an existing bundle folder** — at init,
  `DownloadManager` checks each preset. If `<dataDir>/<targetDir>` exists and
  the preset id is not yet in the `downloads/bundles.json` marker
  (`{ version: 1, adopted: [...] }`), it registers a normal queued task with
  the fixed task id and persists a `bundle` plan in `downloads.json`.
  Existing files at the target paths are treated as partial or complete:
  complete files are skipped, partial files resume via HTTP Range, and every
  file is then checked for exact size and SHA-256. The marker prevents
  re-adoption after cancel or dismiss; a fresh install with no such folder
  shows no extra task.

### Changed

- **Bundle plans in `DownloadManager`** — restored bundle plans are
  validated: `targetDir` must be a safe relative path under `dataDir` that
  has no top-level component named `models/`, `partial/`, `downloads/`,
  `logs/` or `runtime/`;
  target resolution must stay inside the bundle directory; file paths must be
  safe, unique and relative; URLs must be `http(s)` without credentials;
  SHA-256 must be 64 hex digits and sizes must be positive. Byte streams go
  directly into the target files under the bundle folder (model tasks still
  use `partial/<taskId>/<n>.part`). Bundle verification requires the exact
  size and pinned SHA-256 but **not** the `GGUF` magic, because the kit
  includes a `.tar.gz` engine and a `.exe` installer. Completion does not
  move or install files into `models/`, create a `ModelStore` entry, change
  the provider/model selector or fire `onModelsChanged`; the task drops its
  plan as completed model tasks do.
- **Two independent scheduling lanes** — normal model downloads still run
  one at a time among themselves; one separate bundle lane allows one bundle
  transfer alongside one model transfer (at most two concurrent transfers).
  `dispose`/restart still parks active tasks as `paused` and resume continues
  them; `waitForIdle` covers both lanes.
- **Existing download-list UI** — a bundle task renders as a normal row with
  name `Qwen4-35B-A3B · Strata 8GB 套件`, meta
  `Hugging Face · UD-IQ4_XS · Strata 8GB`, progress, speed/ETA and
  `文件 x/6`, plus the usual pause/resume/cancel/retry/dismiss actions. On
  completion it shows 已完成 / 移除记录 and keeps the downloaded files.
  Cancel removes only unfinished bundle files and leaves completed files (and
  any separately extracted engine) in place; dismiss keeps all files.
- **Version and documentation** — package version (package.json,
  package-lock.json, `PLUGIN_VERSION`) and current-version references in the
  READMEs, architecture/development guides, security policy, issue/PR
  templates and release-workflow examples are now 1.2.1; the contribution
  guide, NOTICE and architecture now state the bundle contribution and
  security boundaries.
  Both READMEs add an "Attached asset bundles" section covering the Qwen4
  Strata kit, paths, adoption, verification and limits; architecture, development,
  security, NOTICE and templates describe the download-only boundary.

### Verified

- **Local integration on the development Windows machine** — the plugin
  reload log showed `已接入附加下载任务：Qwen4-35B-A3B · Strata 8GB 套件（6 个文件）`
  and `downloads init done — count=4`. `downloads.json` held both the Qwen4
  Q4_K_M model task and the bundle task as `downloading` concurrently
  (roughly 1.5–1.8 MB/s each, sharing bandwidth); the bundle was at
  `filesDone=2/6` (engine + installer complete), and the MTP file had resumed
  and was growing. The engine archive SHA-256 matched the official
  `17ad9e…` digest and the installer matched `fed079…`. The old external curl
  script was stopped before the reload. `/state` returned 401 unauthenticated
  as expected and reported `models=3` all along: the bundle did not add a
  model. The bundle run was not completed during this check; it was download
  and verification only.
- **Tests** — with all optional real models configured, the full local suite
  passed **177/177** on Windows: the two additional tests are in
  `tests/downloads.test.ts` — `asset bundle: adopts an existing folder once,
  resumes and verifies in place, never installs a model` and
  `Strata Qwen4 bundle preset: six pinned files, safe relative paths and
  upstream checksums`; that suite now has 18 tests. Without optional test
  models the suite is **175 passed + 2 skipped** (the text and vision runtime
  integration tests skip). `npm run verify` passed (50 text files scanned,
  0 warnings).
- All 1.2.0 verification claims remain as recorded above (Windows 11 +
  RTX 4060 8 GB text/vision runs, SmolVLM only for real-image recognition,
  b12823 for real chat, b13146 install/`--version`, no macOS/Linux end-to-end
  run). Provenance classification and the minimum-memory hint were not
  changed in this release.

### Limitations

- **The bundle is a download kit, not a model runtime or a Strata installer.**
  The plugin downloads and SHA-256-verifies the six files; it does not extract
  the engine archive, run the installer, convert or prepare the GGUF
  trunk/pack, or start Strata. Qwen4 is not loaded through this plugin's
  `llama-server` route, nothing is added to the model selector, and no
  `onModelsChanged` notification is sent. Strata still has to prepare and
  use the files itself.
- **Benchmark provenance** — the community wiseaser route reported its
  benchmark on **8 GB VRAM + 32 GB RAM + NVMe + Strata 0.1.74**. The pinned
  inputs include the newer engine 0.1.84 archive and Strata 0.2.34 installer
  from the same release train. This repository/plugin does not claim that the
  kit runs on 15 GB-RAM machines, or that any particular machine can run
  Qwen4; no end-to-end Qwen4 generation was run by this project.
- **Third-party executable content** — the engine archive and installer are
  upstream GitHub release assets, not signed or endorsed by this project,
  and are never executed or installed by the plugin. The pinned SHA-256
  proves the bytes match the upstream files at pin time; it is not a safety
  audit. Read and accept the upstream licenses and terms before using them.
- **Adoption is startup-only and opt-in by folder** — a new install with no
  `qwen4-8gb-strata/` folder gets no bundle task and no download; there is no
  separate Add-bundle button. After cancel or dismiss the marker stops
  re-adoption until the marker is reset; completed files are kept on cancel
  while unfinished files are removed. At most one bundle transfer and one
  model transfer may run at once (two transfers total).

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
